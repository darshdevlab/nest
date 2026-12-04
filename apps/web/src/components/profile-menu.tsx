"use client";

import { useEffect, useState } from "react";
import { Compass, FlaskConical, LogOut } from "lucide-react";
import { useSimulation } from "@/components/simulation-context";

export function ProfileMenu({
  name,
  organization,
  role,
  ready,
}: {
  name: string;
  email: string;
  organization: string | null;
  role: string | null;
  ready: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [confirmMode, setConfirmMode] = useState<"live" | "test" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { simulation, setSimulation, switching } = useSimulation();

  useEffect(() => {
    if (!confirmMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmMode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmMode]);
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

  function startTour() {
    sessionStorage.setItem("nest-tour", "active");
    sessionStorage.setItem("nest-tour-step", "0");
    window.location.assign("/integrations");
  }

  if (!ready) {
    return (
      <div data-testid="profile-menu" aria-busy="true" className="flex w-full min-w-0 flex-col gap-3">
        <div className="h-10 rounded-lg bg-muted" />
        <div className="h-9 rounded-lg" />
        <div className="h-9 rounded-lg" />
        <div className="flex h-[38px] items-center gap-3 px-1">
          <span className="size-8 shrink-0 rounded-full bg-muted" />
          <span className="h-3 w-24 rounded bg-muted" />
        </div>
      </div>
    );
  }

  return (
    <div data-testid="profile-menu" className="relative flex w-full min-w-0 flex-col gap-3">
      <div role="group" aria-label="Mode" aria-busy={switching} className={`grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 ${switching ? "opacity-70" : ""}`}>
        <button
          type="button"
          data-testid="mode-test"
          aria-pressed={simulation}
          onClick={() => {
            if (simulation) return;
            setConfirmMode("test");
          }}
          className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-sm font-semibold ${simulation ? "bg-[#6d4cff] text-white" : "text-muted-foreground"}`}
        >
          <FlaskConical className="size-3.5" aria-hidden="true" data-testid={simulation ? "test-mode-badge" : undefined} />
          Test
        </button>
        <button
          type="button"
          data-testid="mode-live"
          aria-pressed={!simulation}
          onClick={() => {
            if (!simulation) return;
            setConfirmMode("live");
          }}
          className={`flex h-8 items-center justify-center rounded-md text-sm font-semibold ${simulation ? "text-muted-foreground" : "bg-[#2145ff] text-white"}`}
        >
          Live
        </button>
      </div>
      <button
        type="button"
        data-testid="take-tour"
        onClick={startTour}
        className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-foreground hover:bg-muted"
      >
        <Compass className="size-4 shrink-0" aria-hidden="true" />
        Product tour
      </button>
      <button
        type="button"
        data-testid="sign-out"
        disabled={pending}
        onClick={() => void signOut()}
        className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium text-foreground hover:bg-muted disabled:text-muted-foreground"
      >
        <LogOut className="size-4 shrink-0" aria-hidden="true" />
        {pending ? "Signing out" : "Log out"}
      </button>
      <div className="flex items-center gap-3 px-1">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials || "·"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{name}</span>
          {organization ? (
            <span className="mt-0.5 block truncate text-xs leading-4 text-muted-foreground" data-testid="workspace">
              {organization} · {role}
            </span>
          ) : null}
        </span>
      </div>
      <span className="sr-only" data-testid="test-mode-state">
        {simulation ? "Test" : "Live"}
      </span>
      {error ? (
        <p className="text-xs text-error-text" role="alert">
          {error}
        </p>
      ) : null}
      {confirmMode ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142033]/50 p-4" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="switch-live-title" className="w-full max-w-sm rounded-[12px] border border-border bg-card p-4">
            <h2 id="switch-live-title" className="text-base font-semibold">{confirmMode === "live" ? "Switch to Live?" : "Switch to Test?"}</h2>
            <p className="mt-2 text-sm text-muted-foreground">Current integrations stay saved and will be waiting when you switch back.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="h-9 rounded-lg px-3 text-sm font-semibold" onClick={() => setConfirmMode(null)}>
                Cancel
              </button>
              <button
                type="button"
                data-testid={confirmMode === "live" ? "confirm-live" : "confirm-test"}
                className={`h-9 rounded-lg px-3 text-sm font-semibold text-white ${confirmMode === "live" ? "bg-[#2145ff]" : "bg-[#6d4cff]"}`}
                onClick={() => {
                  const next = confirmMode === "test";
                  setConfirmMode(null);
                  void setSimulation(next);
                }}
              >
                {confirmMode === "live" ? "Switch to Live" : "Switch to Test"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
