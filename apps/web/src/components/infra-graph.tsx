"use client";

import { Box, Database, GitPullRequest, Plug, Shield, Sparkles, Workflow, Zap, type LucideIcon } from "lucide-react";

const STEPS: Array<{ id: string; name: string; role: string; icon: LucideIcon }> = [
  { id: "openrouter", name: "OpenRouter", role: "Models", icon: Sparkles },
  { id: "workflow", name: "Vercel Workflow", role: "Orchestration", icon: Workflow },
  { id: "gateway", name: "Tool Gateway", role: "Policy and secrets", icon: Shield },
  { id: "sandbox", name: "Sandbox", role: "Isolated tests", icon: Box },
  { id: "github", name: "GitHub", role: "Pull requests", icon: GitPullRequest },
  { id: "functions", name: "Vercel Functions", role: "Runtime", icon: Zap },
  { id: "neon", name: "Neon", role: "Database", icon: Database },
];

export function InfraGraph({
  accent,
  active,
  integration,
  status,
  dense = false,
}: {
  accent: string;
  active?: string | null;
  integration?: string | null;
  status?: string | null;
  dense?: boolean;
}) {
  const named = integration?.trim() ?? "";
  const steps = named
    ? [...STEPS, { id: "integration", name: named, role: "Integration", icon: Plug }]
    : [...STEPS];
  return (
    <ol className="flex w-full min-w-0 flex-col" data-testid="infra-graph">
      {steps.map((step, index) => {
        const Icon = step.icon;
        const highlighted = (step.id === "integration" && named.length > 0) || (step.id !== "integration" && step.id === active);
        const last = index === steps.length - 1;
        return (
          <li key={step.id} className="flex min-w-0 gap-3" data-testid={`infra-step-${step.id}`}>
            <div className="flex w-7 shrink-0 flex-col items-center">
              <span
                className="flex size-7 items-center justify-center rounded-full border border-border bg-card text-muted-foreground"
                style={highlighted ? { borderColor: accent, color: accent } : undefined}
              >
                <Icon className="size-3.5" aria-hidden="true" />
              </span>
              {last ? null : <span className="my-1 w-px flex-1 bg-border" aria-hidden="true" />}
            </div>
            <div
              className={`mb-2 flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border border-border bg-card ${dense ? "px-2.5 py-1.5" : "px-3 py-2"}`}
              style={highlighted ? { borderColor: accent, backgroundColor: `${accent}14` } : undefined}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-foreground" style={highlighted ? { color: accent } : undefined}>
                  {step.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{step.role}</span>
              </span>
              {step.id === "integration" && status ? (
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[11px] leading-4 font-semibold text-white"
                  style={{ backgroundColor: accent }}
                  data-testid="infra-integration-status"
                >
                  {status}
                </span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
