"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LogOut } from "lucide-react";

export function ProfileMenu({ name, email }: { name: string; email: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const label = name || "Signed in";
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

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
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-tint/70"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-testid="profile-menu"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs leading-4 font-semibold text-white">
          {initials || "·"}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm leading-5 font-medium text-foreground">{label}</span>
          <span className="block truncate text-xs leading-4 text-muted-foreground">{email}</span>
        </span>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          data-testid="profile-menu-panel"
          className="absolute bottom-full left-0 z-30 mb-2 w-full min-w-56 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-[0_12px_40px_rgba(17,27,49,0.12)]"
        >
          <p className="truncate px-2 pt-1 text-sm leading-5 font-medium">{label}</p>
          <p className="truncate px-2 pb-2 text-xs leading-4 text-muted-foreground">{email}</p>
          <button
            type="button"
            role="menuitem"
            data-testid="take-tour"
            onClick={() => {
              sessionStorage.setItem("nest-tour", "active");
              sessionStorage.setItem("nest-tour-step", "0");
              window.location.assign("/integrations");
            }}
            className="flex h-10 w-full items-center rounded-lg px-2 text-sm leading-5 font-medium text-foreground hover:bg-tint"
          >
            Take the tour
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="sign-out"
            disabled={pending}
            onClick={() => void signOut()}
            className="flex h-10 w-full items-center gap-2 rounded-lg px-2 text-sm leading-5 font-medium text-foreground hover:bg-tint disabled:opacity-50"
          >
            <LogOut className="size-4" aria-hidden="true" />
            {pending ? "Signing out" : "Sign out"}
          </button>
          {error ? (
            <p className="px-2 pt-1 text-xs leading-4 text-error-text" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
