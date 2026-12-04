"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/toast";
import { api } from "@/lib/api";
import { useProfile } from "@/components/profile-context";
import { rememberedProfile } from "@/lib/session-profile";

const AGENT_LABELS: Record<string, string> = {
  orchestrator: "Orchestrator",
  "doc-reader": "Doc Reader",
  architect: "Architect",
  developer: "Developer",
  tester: "Tester",
  qa: "QA",
  devops: "DevOps",
  monitor: "Monitor",
};

export function SettingsView() {
  const toast = useToast();
  const profile = useProfile();
  const known = rememberedProfile();
  const [name, setName] = useState(profile.name || known?.name || "");
  const [email, setEmail] = useState(profile.email || known?.email || "");
  const [review, setReview] = useState<"auto" | "always">("always");
  const [hint, setHint] = useState<string | null>(null);
  const [runCap, setRunCap] = useState("2.50");
  const [ceiling, setCeiling] = useState("5.00");
  const [agents, setAgents] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [github, setGithub] = useState<{ repo: string; hint: string | null; source: string | null }>({ repo: "", hint: null, source: null });
  const [githubSources, setGithubSources] = useState<Array<{ id: string; name: string }>>([]);
  const loadId = useRef(0);

  useEffect(() => {
    const id = ++loadId.current;
    Promise.all([
      api<{ name: string; email: string }>("/api/session"),
      api<{ review: "auto" | "always" }>("/api/system/halt"),
      api<{ hint: string | null }>("/api/provider-key"),
      api<{ runCapUsd: number; safetyCeilingUsd?: number; agents: Record<string, number> }>("/api/budgets"),
    ])
      .then(([session, flags, key, budgets]) => {
        if (id !== loadId.current) return;
        setName(session.name);
        setEmail(session.email);
        setReview(flags.review);
        setHint(key.hint);
        setRunCap(budgets.runCapUsd.toFixed(2));
        setCeiling((budgets.safetyCeilingUsd ?? 5).toFixed(2));
        setAgents(Object.fromEntries(Object.entries(budgets.agents).map(([id, value]) => [id, value.toFixed(2)])));
      })
      .catch((reason: Error) => {
        if (id === loadId.current) setError(reason.message);
      });
  }, []);

  useEffect(() => {
    api<{ repo: string; hint: string | null; source: string | null }>("/api/github-token").then(setGithub).catch(() => undefined);
    api<Array<{ id: string; name: string; app?: string }>>("/api/integrations")
      .then((rows) => setGithubSources(rows.filter((row) => /github/i.test(`${row.app ?? ""} ${row.name}`)).map((row) => ({ id: row.id, name: row.name }))))
      .catch(() => undefined);
  }, []);

  async function saveGithub(body: Record<string, string>, form?: HTMLFormElement) {
    setPending("github");
    setError(null);
    try {
      const saved = await api<{ repo: string; hint: string; source: string; login: string | null }>("/api/github-token", { method: "POST", body: JSON.stringify(body) });
      setGithub({ repo: saved.repo, hint: saved.hint, source: saved.source });
      form?.reset();
      toast(saved.login ? `GitHub connected as ${saved.login}` : "GitHub connected");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the GitHub token.");
    } finally {
      setPending(null);
    }
  }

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
    loadId.current += 1;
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
    <div className="grid grid-cols-1 w-full gap-4 xl:grid-cols-2" data-tour="tour-settings">
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0">
        <h2 className="text-base font-semibold">Profile</h2>
        <p className="text-sm">{profile.name || name || "Loading your profile"}</p>
        {profile.email || email ? <p className="text-sm text-muted-foreground">{profile.email || email}</p> : null}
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
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0" data-testid="github-settings">
        <h2 className="text-base font-semibold">GitHub for pull requests</h2>
        <p className="text-sm text-muted-foreground">
          DevOps opens a pull request in {github.repo || "the integrations repo"} and merges it when CI passes. The token needs Contents and Pull requests set to read and write. Stored encrypted. Last 4 only.
        </p>
        <p className="text-sm" data-testid="github-token-hint">
          {github.source === "server" ? "Connected on the server" : github.hint ?? "Not connected"}
        </p>
        <form
          className="flex flex-col gap-3 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void saveGithub({ token: String(new FormData(form).get("github") ?? "") }, form);
          }}
        >
          <Input name="github" type="password" autoComplete="off" aria-label="GitHub token" placeholder="GitHub token" className="flex-1" data-testid="github-token-input" required />
          <Button type="submit" disabled={pending === "github"} data-testid="github-token-save">
            {pending === "github" ? "Checking" : github.hint ? "Replace" : "Connect"}
          </Button>
        </form>
        {githubSources.map((source) => (
          <Button key={source.id} type="button" variant="outline" disabled={pending === "github"} data-testid="github-token-reuse" onClick={() => void saveGithub({ fromIntegration: source.id })}>
            Use the token saved on {source.name}
          </Button>
        ))}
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
      </Card>
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0 xl:col-span-2">
        <h2 className="text-base font-semibold">Spend</h2>
        <p className="text-sm text-muted-foreground">The per-run cap starts at $2.50. Nest checks this number before a run continues. Change it here.</p>
        <form
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            setPending("budget");
            const nextAgents = Object.fromEntries(Object.entries(agents).map(([id, value]) => [id, Number(value)]));
            api("/api/budgets", { method: "POST", body: JSON.stringify({ runCapUsd: Number(runCap), safetyCeilingUsd: Number(ceiling), agents: nextAgents }) })
              .then(() => toast("Spend caps saved"))
              .catch((reason: Error) => setError(reason.message))
              .finally(() => setPending(null));
          }}
        >
          <label className="text-sm font-medium">
            Per run cap (USD)
            <Input className="mt-1" inputMode="decimal" value={runCap} onChange={(event) => setRunCap(event.target.value)} data-testid="run-cap" />
          </label>
          <label className="text-sm font-medium">
            Safety ceiling (USD)
            <Input className="mt-1" inputMode="decimal" value={ceiling} onChange={(event) => setCeiling(event.target.value)} data-testid="safety-ceiling" />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">A run cannot pass this amount, even if the per-run cap is higher. Change it here.</span>
          </label>
          {Object.entries(agents).map(([id, value]) => (
            <label key={id} className="text-sm font-medium">
              {AGENT_LABELS[id] ?? id}
              <Input className="mt-1" inputMode="decimal" value={value} onChange={(event) => setAgents((current) => ({ ...current, [id]: event.target.value }))} />
            </label>
          ))}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={pending === "budget"}>{pending === "budget" ? "Saving" : "Save spend caps"}</Button>
          </div>
        </form>
      </Card>
      {error ? <p className="text-sm text-error-text xl:col-span-2">{error}</p> : null}
    </div>
  );
}
