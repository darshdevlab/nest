"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

const steps = [
  {
    href: "/integrations",
    target: "integrations",
    title: "Integrations",
    body: "Each API you connect shows up here. A new account starts empty.",
  },
  {
    href: "/new",
    target: "docs-url",
    title: "Paste the API docs",
    body: "Start a run from the https URL of the API docs. Nest reads that page.",
  },
  {
    href: "/army",
    target: "army",
    title: "Agent Army",
    body: "Orchestrator plus Doc Reader, Architect, Developer, Tester, QA, DevOps, and Monitor.",
  },
  {
    href: "/army",
    target: "timeline",
    title: "Run timeline",
    body: "Every agent posts a step as the run moves from docs to production.",
  },
  {
    href: "/army",
    target: "guardrails",
    title: "Guardrail gates",
    body: "Egress, GET only, secret isolation, the $1 spend cap, risk, sandbox, and review.",
  },
  {
    href: "/audit",
    target: "audit",
    title: "Audit and spend",
    body: "Total spend comes first, then each integration, then each agent on a run.",
  },
  {
    href: "/settings",
    target: "token",
    title: "OpenRouter key",
    body: "The OpenRouter key is saved here, encrypted, and shown as the last 4 characters.",
  },
  {
    href: "/settings",
    target: "review",
    title: "Review mode",
    body: "User review is the default. You can switch a run to automatic.",
  },
] as const;

export function ProductTour({ ready, completed }: { ready: boolean; completed: boolean }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!ready) return;
    const mode = sessionStorage.getItem("nest-tour");
    if (mode === "active") {
      setIndex(Number(sessionStorage.getItem("nest-tour-step") ?? "0") || 0);
      setOpen(true);
      return;
    }
    if (!completed && mode !== "done") {
      sessionStorage.setItem("nest-tour", "active");
      sessionStorage.setItem("nest-tour-step", "0");
      setIndex(0);
      setOpen(true);
    }
  }, [ready, completed]);

  useEffect(() => {
    if (!open) return;
    const step = steps[index] ?? steps[0];
    const nodes = [...document.querySelectorAll(`[data-tour="${step.target}"]`)];
    const visible = nodes.find((node) => (node as HTMLElement).getBoundingClientRect().width > 0) ?? nodes[0];
    if (visible) visible.scrollIntoView({ block: "nearest", inline: "nearest" });
    function measure() {
      const current = [...document.querySelectorAll(`[data-tour="${step.target}"]`)];
      const node = current.find((item) => (item as HTMLElement).getBoundingClientRect().width > 0) ?? current[0];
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
        className="fixed right-4 bottom-52 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-foreground shadow-[0_18px_50px_rgba(17,27,49,0.16)]"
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
