"use client";

import { useState } from "react";
import { ArrowDown, ArrowRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { HealthItem, MatrixRow } from "@/components/infra-board";

const STAGES = ["Doc read", "Keys", "Plan", "Generate", "Test in sandbox", "PR", "CI", "Merge", "Promote", "Watching production"] as const;

const NODES = [
  { id: "openrouter", name: "OpenRouter", role: "Plans the run" },
  { id: "workflow", name: "Vercel Workflow", role: "Approval gates" },
  { id: "gateway", name: "Tool Gateway", role: "Auth and policy" },
  { id: "sandbox", name: "Sandbox", role: "Runs the tests" },
  { id: "github", name: "GitHub", role: "Pull request and CI" },
  { id: "functions", name: "Vercel Functions", role: "Sync runtime" },
  { id: "neon", name: "Neon", role: "CloudEagle data" },
] as const;

const COLORS = ["#6d4cff", "#2145ff", "#12b76a", "#f79009", "#f04438", "#0e9384", "#875bf7"];

export function nodeForPhase(phase: string) {
  if (phase === "Doc read" || phase === "Plan") return "openrouter";
  if (phase === "Keys") return "gateway";
  if (phase === "Generate" || phase === "Test in sandbox") return "sandbox";
  if (phase === "PR" || phase === "CI" || phase === "Merge" || phase === "Waiting for GitHub") return "github";
  if (phase === "Promote" || phase === "Watching production") return "functions";
  if (phase === "Fetching data / Running") return "neon";
  return "workflow";
}

function healthOf(health: HealthItem[], id: string): HealthItem["status"] {
  return health.find((item) => item.id === id)?.status ?? "unknown";
}

export function InfraDiagram({
  health,
  rows,
  activity,
}: {
  health: HealthItem[];
  rows: MatrixRow[];
  activity?: string;
}) {
  const reduce = useReducedMotion();
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [rowId, setRowId] = useState<string | null>(null);
  const selected = rowId ? rows.filter((row) => row.id === rowId) : nodeId ? rows.filter((row) => nodeForPhase(row.phase) === nodeId) : rows;
  const focus = rowId ? rows.find((row) => row.id === rowId) : null;

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="infra-diagram">
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={!rowId && !nodeId} className={`rounded-full px-3 py-1 text-xs font-semibold ${!rowId && !nodeId ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`} onClick={() => { setNodeId(null); setRowId(null); }}>
          All paths
        </button>
        {rows.map((row, index) => (
          <button
            key={row.id}
            type="button"
            aria-pressed={rowId === row.id}
            className="rounded-full px-3 py-1 text-xs font-semibold text-white"
            style={{ background: COLORS[index % COLORS.length], opacity: !rowId || rowId === row.id ? 1 : 0.35 }}
            onClick={() => { setRowId(row.id === rowId ? null : row.id); setNodeId(null); }}
          >
            {row.name}
          </button>
        ))}
      </div>
      <div className="min-w-0">
        <ol className="flex min-w-0 flex-col items-stretch gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-y-3">
          {NODES.map((node, index) => {
            const status = healthOf(health, node.id);
            const here = selected.filter((row) => nodeForPhase(row.phase) === node.id);
            const onPath = !focus || NODES.findIndex((item) => item.id === nodeForPhase(focus.phase)) >= index;
            const dim = Boolean(focus) && !onPath;
            const unhealthy = status === "down" || status === "degraded";
            const color = status === "down" ? "#f04438" : status === "degraded" || status === "unknown" ? "#f79009" : "#12b76a";
            return (
              <li key={node.id} className="flex min-w-0 flex-col items-stretch sm:flex-row sm:items-center">
                <button
                  type="button"
                  data-testid={`infra-node-${node.id}`}
                  aria-pressed={nodeId === node.id}
                  onClick={() => { setNodeId(node.id === nodeId ? null : node.id); setRowId(null); }}
                  className={`relative flex min-w-0 flex-col gap-1 rounded-2xl border bg-card px-3 py-3 text-left sm:min-h-[104px] sm:w-[156px] ${nodeId === node.id ? "border-primary" : "border-border"} ${dim ? "opacity-35" : ""}`}
                >
                  <motion.span
                    className="size-2.5 rounded-full"
                    style={{ background: color }}
                    animate={reduce ? undefined : unhealthy ? { x: [0, -2, 2, -1, 0] } : here.length ? { scale: [1, 1.35, 1] } : undefined}
                    transition={reduce ? undefined : { duration: unhealthy ? 0.6 : 1.6, repeat: Infinity }}
                  />
                  <span className="text-sm font-semibold">{node.name}</span>
                  <span className="text-xs text-muted-foreground">{node.role}</span>
                  {here.map((row) => {
                    const label = `${row.name}: ${activity && rows.length === 1 ? activity : row.phase}`;
                    return (
                      <span key={row.id} title={label} className="mt-1 block max-w-full truncate whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: COLORS[rows.indexOf(row) % COLORS.length] }}>
                        {label}
                      </span>
                    );
                  })}
                </button>
                {index < NODES.length - 1 ? (
                  <span className={`relative flex h-5 items-center justify-center sm:h-auto sm:w-7 sm:shrink-0 ${dim ? "opacity-35" : ""}`} aria-hidden="true" data-testid="infra-arrow">
                    <ArrowDown className="size-4 text-primary sm:hidden" strokeWidth={2.5} />
                    <span className="relative hidden h-0.5 w-full overflow-hidden rounded-full bg-primary/40 sm:block">
                      {!reduce && !dim ? (
                        <motion.span
                          className="absolute -top-px size-1 rounded-full bg-primary"
                          animate={{ left: ["-10%", "110%"] }}
                          transition={{ duration: here.length ? 1.1 : 2.4, repeat: Infinity, ease: "linear" }}
                        />
                      ) : null}
                    </span>
                    <ArrowRight className="-ml-2 hidden size-4 shrink-0 text-primary sm:block" strokeWidth={2.5} />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
      {selected.length === 0 ? <p className="text-sm text-muted-foreground">No integration is on this component.</p> : null}
    </div>
  );
}

export function StageProgress({ rows }: { rows: MatrixRow[] }) {
  return (
    <div className="flex flex-col gap-3" data-testid="infra-matrix">
      <h2 className="text-sm font-semibold">Pipeline progress</h2>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No integrations yet.</p> : rows.map((row) => {
        const current = STAGES.indexOf(row.phase as (typeof STAGES)[number]);
        return (
          <div key={row.id}>
            <p className="text-sm font-semibold">{row.name}</p>
            <ol className="mt-1 flex gap-1 overflow-x-auto">
              {STAGES.map((phase, index) => {
                const state = current < 0 ? "pending" : index < current ? "done" : index === current ? "now" : "pending";
                return (
                  <li key={phase} title="Time not recorded" className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${state === "now" ? "animate-pulse bg-primary text-primary-foreground" : state === "done" ? "bg-tint text-primary" : "bg-muted text-muted-foreground"}`}>
                    {phase}
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </div>
  );
}
