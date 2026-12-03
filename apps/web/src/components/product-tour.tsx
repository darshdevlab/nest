"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

const steps = [
  {
    href: "/integrations",
    target: "tour-integrations",
    title: "Integrations",
    body: "Each API you connect is one row. Test mode keeps one sample app. Live mode hides it.",
  },
  {
    href: "/integrations",
    target: "tour-open",
    title: "Integration chat",
    body: "Open an app to see every agent, the handoffs, the documents, and the pull request. Only the Orchestrator talks to you.",
  },
  {
    href: "/data",
    target: "tour-data",
    title: "Data",
    body: "Synced users, licences, and a chart of who is active.",
  },
  {
    href: "/monitoring",
    target: "tour-monitoring",
    title: "Monitoring",
    body: "Last sync, success rate, latency, records, and the next sync.",
  },
  {
    href: "/infra",
    target: "tour-infra",
    title: "Infra",
    body: "Functions, the database, workflow, sandboxes, and pipelines.",
  },
  {
    href: "/alerts",
    target: "tour-alerts",
    title: "Alerts",
    body: "Approvals, pull requests, syncs, and token warnings land here.",
  },
  {
    href: "/army",
    target: "tour-army",
    title: "Agent Army",
    body: "Open a role for its model, why it was chosen, memory, and lessons.",
  },
  {
    href: "/audit",
    target: "tour-audit",
    title: "Audit and spend",
    body: "Total spend, then each integration, then each run and agent.",
  },
  {
    href: "/settings",
    target: "tour-settings",
    title: "Settings",
    body: "Profile, password, the OpenRouter key, review policy, and the spend cap. Test mode is the account menu in the sidebar.",
  },
] as const;

function stepForPath(path: string): number {
  return steps.findIndex((step) => path === step.href || path.startsWith(`${step.href}/`));
}

export function ProductTour({ ready, completed }: { ready: boolean; completed: boolean }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!ready) return;
    const mode = sessionStorage.getItem("nest-tour");
    const pathIndex = stepForPath(window.location.pathname);
    const stored = Number(sessionStorage.getItem("nest-tour-step"));
    const storedStep = steps[stored];
    const path = window.location.pathname;
    const storedMatches = Boolean(storedStep && (path === storedStep.href || path.startsWith(`${storedStep.href}/`)));
    const here = storedMatches ? stored : pathIndex >= 0 ? pathIndex : 0;
    if (mode === "active") {
      setIndex(here);
      sessionStorage.setItem("nest-tour-step", String(here));
      setOpen(true);
      return;
    }
    if (!completed && mode !== "done") {
      sessionStorage.setItem("nest-tour", "active");
      sessionStorage.setItem("nest-tour-step", String(here));
      setIndex(here);
      setOpen(true);
    }
  }, [ready, completed]);

  useEffect(() => {
    if (!open) return;
    const step = steps[index] ?? steps[0];
    function pick(nodes: Element[]) {
      const visible = nodes.filter((node) => (node as HTMLElement).getBoundingClientRect().width > 0);
      return visible.find((node) => node.closest("nav")) ?? visible[0] ?? nodes[0];
    }
    const visible = pick([...document.querySelectorAll(`[data-tour="${step.target}"]`)]);
    if (visible) visible.scrollIntoView({ block: "nearest", inline: "nearest" });
    function measure() {
      const node = pick([...document.querySelectorAll(`[data-tour="${step.target}"]`)]);
      if (!node) {
        setBox(null);
        return;
      }
      const rect = (node as HTMLElement).getBoundingClientRect();
      setBox({ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 });
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open, index]);

  function go(next: number) {
    const bounded = Math.max(0, Math.min(steps.length - 1, next));
    sessionStorage.setItem("nest-tour", "active");
    sessionStorage.setItem("nest-tour-step", String(bounded));
    const step = steps[bounded];
    if (step && window.location.pathname !== step.href) {
      window.location.assign(step.href);
      return;
    }
    setIndex(bounded);
  }

  async function finish() {
    sessionStorage.setItem("nest-tour", "done");
    setOpen(false);
    await api("/api/account/tour", { method: "POST", body: JSON.stringify({ completed: true }) }).catch(() => undefined);
  }

  if (!open) return null;
  const step = steps[index] ?? steps[0];

  return (
    <>
      {box ? (
        <div
          className="pointer-events-none fixed z-40 rounded-xl ring-2 ring-primary"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
          data-testid="tour-highlight"
        />
      ) : null}
      <div
        className="fixed bottom-28 left-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-foreground shadow-[0_18px_50px_rgba(17,27,49,0.16)] md:left-72"
        data-testid="tour"
        role="dialog"
        aria-label="Product tour"
      >
        <p className="text-xs font-semibold tracking-wide text-primary uppercase" data-testid="tour-progress">
          Step {index + 1} of {steps.length}
        </p>
        <p className="text-base font-semibold" data-testid="tour-title">
          {step.title}
        </p>
        <p className="text-sm leading-5 text-muted-foreground">{step.body}</p>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="text-sm font-medium text-muted-foreground" data-testid="tour-skip" onClick={() => void finish()}>
            Skip
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              className="h-9 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-40"
              data-testid="tour-back"
              disabled={index === 0}
              onClick={() => go(index - 1)}
            >
              Back
            </button>
            {index === steps.length - 1 ? (
              <button type="button" className="h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-white" data-testid="tour-next" onClick={() => void finish()}>
                Done
              </button>
            ) : (
              <button type="button" className="h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-white" data-testid="tour-next" onClick={() => go(index + 1)}>
                Next
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
