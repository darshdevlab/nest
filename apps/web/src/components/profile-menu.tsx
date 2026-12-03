"use client";

import { useState } from "react";
import { useSimulation } from "@/components/simulation-context";

export function ProfileMenu({ name, email }: { name: string; email: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ready, simulation, llm, setSimulation } = useSimulation();
  const label = name || "Signed in";
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  async function signOut() {
    setPending(true);
    setError(null);
    const response = await fetch("/api/auth/sign-out", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!response.ok) {
      setPending(false);
      setError("Could not sign out.");
      return;
    }
    window.location.assign("/");
  }

  return (
    <div data-testid="profile-menu">
      <div className="flex items-center gap-3 px-1 py-1">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs leading-4 font-semibold text-white">
          {initials || "·"}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm leading-5 font-medium text-foreground">{label}</span>
          <span className="block truncate text-xs leading-4 text-muted-foreground">{email}</span>
        </span>
      </div>
      {ready ? (
        <div className="mt-2 flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={simulation}
              aria-label="Test mode"
              data-testid="test-mode"
              onClick={() => void setSimulation(!simulation)}
              className={`relative h-5 w-9 shrink-0 rounded-full ${simulation ? "bg-amber-500" : "bg-border"}`}
            >
              <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow ${simulation ? "left-4" : "left-0.5"}`} />
            </button>
            <span
              data-testid="test-mode-state"
              className={
                simulation
                  ? "rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-200"
                  : "text-xs font-semibold text-foreground"
              }
            >
              {simulation ? "Test mode on" : "Live mode"}
            </span>
          </div>
          {!simulation && llm === "mock" ? (
            <p className="text-xs leading-4 text-muted-foreground" data-testid="live-mode-hint">
              Add an OpenRouter key to run in live mode.
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="take-tour"
          onClick={() => {
            sessionStorage.setItem("nest-tour", "active");
            sessionStorage.setItem("nest-tour-step", "0");
            window.location.assign("/integrations");
          }}
          className="h-8 rounded-lg border border-border bg-card px-2 text-xs leading-4 font-semibold text-foreground hover:bg-tint"
        >
          Take the tour
        </button>
        <button
          type="button"
          data-testid="sign-out"
          disabled={pending}
          onClick={() => void signOut()}
          className="h-8 rounded-lg border border-border bg-card px-2 text-xs leading-4 font-semibold text-foreground hover:bg-tint disabled:opacity-50"
        >
          {pending ? "Signing out" : "Sign out"}
        </button>
      </div>
      {error ? (
        <p className="px-1 pt-1 text-xs leading-4 text-error-text" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
