"use client";

import { useState } from "react";
import { FlaskConical, MoreHorizontal } from "lucide-react";
import { useSimulation } from "@/components/simulation-context";

export function ProfileMenu({ name, email, ready }: { name: string; email: string; ready: boolean }) {
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { simulation, setSimulation } = useSimulation();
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

  if (!ready) {
    return <div data-testid="profile-menu" className="h-10 w-full" />;
  }

  return (
    <div data-testid="profile-menu" className="relative w-full min-w-0">
      {open ? (
        <div data-testid="profile-menu-panel" className="absolute bottom-full left-0 z-30 mb-2 w-full rounded-xl border border-border bg-card p-2 shadow-lg">
          <button
            type="button"
            role="switch"
            aria-checked={simulation}
            aria-label="Test mode"
            data-testid="test-mode"
            onClick={() => void setSimulation(!simulation)}
            className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-sm font-medium text-foreground hover:bg-tint"
          >
            <span className={`relative h-4 w-7 shrink-0 rounded-full ${simulation ? "bg-primary" : "bg-border"}`}>
              <span className={`absolute top-0.5 size-3 rounded-full bg-white shadow ${simulation ? "left-3.5" : "left-0.5"}`} />
            </span>
            {simulation ? "Test mode" : "Live"}
          </button>
          <button
            type="button"
            data-testid="take-tour"
            onClick={() => {
              sessionStorage.setItem("nest-tour", "active");
              sessionStorage.setItem("nest-tour-step", "0");
              window.location.assign("/integrations");
            }}
            className="mt-1 h-9 w-full rounded-lg px-2 text-left text-sm font-medium text-foreground hover:bg-tint"
          >
            Tour
          </button>
          <button
            type="button"
            data-testid="sign-out"
            disabled={pending}
            onClick={() => void signOut()}
            className="mt-1 h-9 w-full rounded-lg px-2 text-left text-sm font-medium text-foreground hover:bg-tint disabled:opacity-50"
          >
            {pending ? "Signing out" : "Log out"}
          </button>
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials || "·"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">{name}</span>
            {simulation ? (
              <span data-testid="test-mode-badge" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] leading-4 font-semibold text-primary-foreground">
                <FlaskConical className="size-3" aria-hidden="true" />
                Test
              </span>
            ) : null}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{email}</span>
        </span>
        <button
          type="button"
          data-testid="account-menu"
          aria-expanded={open}
          aria-label="Account menu"
          onClick={() => setOpen((value) => !value)}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-tint hover:text-foreground"
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </button>
      </div>
      <span className="sr-only" data-testid="test-mode-state">
        {simulation ? "Test mode" : "Live"}
      </span>
      {error ? (
        <p className="px-1 pt-1 text-xs text-error-text" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
