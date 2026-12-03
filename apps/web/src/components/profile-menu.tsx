"use client";

import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { useSimulation } from "@/components/simulation-context";

export function ProfileMenu({ name, email }: { name: string; email: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ready, simulation, setSimulation } = useSimulation();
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
    <div data-testid="profile-menu" className="w-full min-w-0">
      <div className="flex items-center gap-2 px-1">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">
          {initials || "·"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">{label}</span>
            {simulation ? (
              <span data-testid="test-mode-badge" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] leading-4 font-semibold text-primary-foreground">
                <FlaskConical className="size-3" aria-hidden="true" />
                Test
              </span>
            ) : null}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{email}</span>
        </span>
      </div>
      <div className="mt-2 flex flex-col gap-1.5">
        {ready ? (
          <button
            type="button"
            role="switch"
            aria-checked={simulation}
            aria-label="Test mode"
            data-testid="test-mode"
            onClick={() => void setSimulation(!simulation)}
            className="flex h-8 w-full items-center gap-2 rounded-lg border border-border bg-card px-2 text-left text-xs font-semibold text-foreground"
          >
            <span className={`relative h-4 w-7 shrink-0 rounded-full ${simulation ? "bg-primary" : "bg-border"}`}>
              <span className={`absolute top-0.5 size-3 rounded-full bg-white shadow ${simulation ? "left-3.5" : "left-0.5"}`} />
            </span>
            <span data-testid="test-mode-state" className="inline-flex min-w-0 items-center gap-1 truncate text-foreground">
              {simulation ? "Test mode" : "Live"}
            </span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="take-tour"
          onClick={() => {
            sessionStorage.setItem("nest-tour", "active");
            sessionStorage.setItem("nest-tour-step", "0");
            window.location.assign("/integrations");
          }}
          className="h-8 w-full rounded-lg border border-border bg-card px-2 text-left text-xs font-semibold text-foreground hover:bg-tint"
        >
          Tour
        </button>
        <button
          type="button"
          data-testid="sign-out"
          disabled={pending}
          onClick={() => void signOut()}
          className="h-8 w-full rounded-lg border border-border bg-card px-2 text-left text-xs font-semibold text-foreground hover:bg-tint disabled:opacity-50"
        >
          {pending ? "Signing out" : "Log out"}
        </button>
      </div>
      {error ? (
        <p className="px-1 pt-1 text-xs text-error-text" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
