"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api";
import { useSimulation } from "@/components/simulation-context";

export function SettingsView() {
  const toast = useToast();
  const { simulation, setSimulation } = useSimulation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [review, setReview] = useState<"auto" | "always">("always");
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<{ name: string; email: string }>("/api/session"),
      api<{ review: "auto" | "always" }>("/api/system/halt"),
      api<{ hint: string | null }>("/api/provider-key"),
    ])
      .then(([session, flags, key]) => {
        setName(session.name);
        setEmail(session.email);
        setReview(flags.review);
        setHint(key.hint);
      })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = String(data.get("next") ?? "");
    const confirm = String(data.get("confirm") ?? "");
    if (next !== confirm) {
      setError("New password and confirmation do not match.");
      return;
    }
    setPending("password");
    setError(null);
    const response = await fetch("/api/auth/change-password", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        currentPassword: String(data.get("current") ?? ""),
        newPassword: next,
        revokeOtherSessions: false,
      }),
    });
    setPending(null);
    if (!response.ok) {
      setError("Could not change the password.");
      return;
    }
    event.currentTarget.reset();
    toast("Password updated");
  }

  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending("key");
    setError(null);
    try {
      const saved = await api<{ hint: string }>("/api/provider-key", {
        method: "POST",
        body: JSON.stringify({ key: String(data.get("key") ?? "") }),
      });
      setHint(saved.hint);
      event.currentTarget.reset();
      toast("OpenRouter key saved");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the key.");
    } finally {
      setPending(null);
    }
  }

  async function removeKey() {
    setPending("remove-key");
    await api("/api/provider-key", { method: "DELETE" });
    setHint(null);
    setPending(null);
    toast("OpenRouter key removed");
  }

  async function saveReview(next: "auto" | "always") {
    setReview(next);
    await api("/api/system/review", { method: "POST", body: JSON.stringify({ review: next }) });
    toast(next === "always" ? "User review on" : "Automatic on");
  }

  return (
    <div className="grid w-full gap-4 xl:grid-cols-2">
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0">
        <h2 className="text-base font-semibold">Profile</h2>
        <p className="text-sm">{name}</p>
        <p className="text-sm text-muted-foreground">{email}</p>
      </Card>
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0">
        <h2 className="text-base font-semibold">Change password</h2>
        <form className="flex flex-col gap-3" onSubmit={(event) => void changePassword(event)}>
          <Input name="current" type="password" autoComplete="current-password" aria-label="Current password" placeholder="Current password" required />
          <Input name="next" type="password" autoComplete="new-password" aria-label="New password" placeholder="New password" minLength={8} required />
          <Input name="confirm" type="password" autoComplete="new-password" aria-label="Confirm password" placeholder="Confirm password" minLength={8} required />
          <Button type="submit" disabled={pending === "password"}>
            {pending === "password" ? "Saving" : "Update password"}
          </Button>
        </form>
      </Card>
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0" data-tour="token">
        <h2 className="text-base font-semibold">OpenRouter API key</h2>
        <p className="text-sm text-muted-foreground">Stored encrypted. The chat never sees this key. Last 4 only.</p>
        <p className="text-sm" data-testid="provider-key-hint">
          {hint ?? "No key saved"}
        </p>
        <form className="flex flex-col gap-3 sm:flex-row" onSubmit={(event) => void saveKey(event)}>
          <Input name="key" type="password" autoComplete="off" aria-label="OpenRouter API key" placeholder="OpenRouter API key" className="flex-1" required />
          <Button type="submit" disabled={pending === "key"}>
            {pending === "key" ? "Saving" : hint ? "Replace" : "Save"}
          </Button>
        </form>
        {hint ? (
          <Button type="button" variant="outline" onClick={() => void removeKey()} disabled={pending === "remove-key"}>
            Remove
          </Button>
        ) : null}
      </Card>
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0" data-tour="review">
        <h2 className="text-base font-semibold">Review policy</h2>
        <p className="text-sm text-muted-foreground">User review asks before build, merge, and production.</p>
        <div className="flex gap-2">
          <Button type="button" variant={review === "always" ? "default" : "outline"} data-testid="review-user" onClick={() => void saveReview("always")}>
            User review
          </Button>
          <Button type="button" variant={review === "auto" ? "default" : "outline"} data-testid="review-auto" onClick={() => void saveReview("auto")}>
            Automatic
          </Button>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            data-testid="simulation-toggle"
            onClick={() => void setSimulation(!simulation)}
            className="rounded-full border border-border px-3 py-1 text-sm font-semibold"
          >
            {simulation ? "Test mode" : "Live"}
          </button>
        </div>
      </Card>
      {error ? <p className="text-sm text-error-text xl:col-span-2">{error}</p> : null}
    </div>
  );
}
