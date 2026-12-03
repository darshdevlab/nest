"use client";

import { useState } from "react";
import Link from "next/link";
import { Compass, FlaskConical, MoreHorizontal } from "lucide-react";
import { useSimulation } from "@/components/simulation-context";

export function ProfileMenu({
  name,
  email,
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
  const [open, setOpen] = useState(false);
  const [confirmLive, setConfirmLive] = useState(false);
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

  function startTour() {
    sessionStorage.setItem("nest-tour", "active");
    sessionStorage.setItem("nest-tour-step", "0");
    window.location.assign("/integrations");
  }

  if (!ready) {
    return <div data-testid="profile-menu" className="h-16 w-full" />;
  }

  return (
    <div data-testid="profile-menu" className="relative flex w-full min-w-0 flex-col gap-3">
      <button
        type="button"
        data-testid="take-tour"
        onClick={startTour}
        className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-foreground hover:bg-muted"
      >
        <Compass className="size-4 shrink-0" aria-hidden="true" />
        Product tour
      </button>
      <div role="group" aria-label="Mode" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        <button
          type="button"
          data-testid="mode-test"
          aria-pressed={simulation}
          onClick={() => void setSimulation(true)}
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
            setConfirmLive(true);
          }}
          className={`flex h-8 items-center justify-center rounded-md text-sm font-semibold ${simulation ? "text-muted-foreground" : "bg-[#2145ff] text-white"}`}
        >
          Live
        </button>
      </div>
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials || "·"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium break-words text-foreground">{name}</span>
          <span className="block text-[11px] leading-4 break-all text-muted-foreground" title={email}>
            {email}
          </span>
          {organization ? (
            <span className="mt-0.5 block text-xs leading-4 break-words text-muted-foreground" data-testid="workspace">
              {organization} · {role}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          data-testid="account-menu"
          aria-expanded={open}
          aria-label="Account menu"
          onClick={() => setOpen((value) => !value)}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </button>
      </div>
      {open ? (
        <div data-testid="profile-menu-panel" className="absolute right-0 bottom-12 z-30 w-44 rounded-xl border border-border bg-card p-1 shadow-lg">
          <Link href="/settings" data-testid="account-settings" className="flex h-9 items-center rounded-lg px-3 text-sm font-medium text-foreground hover:bg-muted" onClick={() => setOpen(false)}>
            Settings
          </Link>
          <button
            type="button"
            data-testid="sign-out"
            disabled={pending}
            onClick={() => void signOut()}
            className="flex h-9 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-foreground hover:bg-muted disabled:opacity-100 disabled:text-muted-foreground"
          >
            {pending ? "Signing out" : "Sign out"}
          </button>
        </div>
      ) : null}
      <span className="sr-only" data-testid="test-mode-state">
        {simulation ? "Test mode" : "Live"}
      </span>
      {error ? (
        <p className="text-xs text-error-text" role="alert">
          {error}
        </p>
      ) : null}
      {confirmLive ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142033]/50 p-4" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="switch-live-title" className="w-full max-w-sm rounded-[12px] border border-border bg-card p-4">
            <h2 id="switch-live-title" className="text-base font-semibold">Switch to Live?</h2>
            <p className="mt-2 text-sm text-muted-foreground">Test integrations stay saved and stay hidden until you switch back.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="h-9 rounded-lg px-3 text-sm font-semibold" onClick={() => setConfirmLive(false)}>
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-live"
                className="h-9 rounded-lg bg-[#2145ff] px-3 text-sm font-semibold text-white"
                onClick={() => {
                  setConfirmLive(false);
                  void setSimulation(false);
                }}
              >
                Switch to Live
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
