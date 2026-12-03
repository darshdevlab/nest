"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { EmptyState } from "@/components/empty-state";

interface Secret {
  host: string;
  hint: string;
}

export function SettingsView() {
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const [halt, setHalt] = useState(false);
  const [review, setReview] = useState<"auto" | "always">("auto");
  const [simulation, setSimulation] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api<Secret[]>("/api/secrets"), api<{ halt: boolean; review: "auto" | "always"; simulation: boolean }>("/api/system/halt")])
      .then(([rows, flags]) => {
        setSecrets(rows);
        setHalt(flags.halt);
        setReview(flags.review);
        setSimulation(flags.simulation);
      })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(null);
    setSaved(null);
    try {
      const rows = await api<Secret[]>("/api/secrets", {
        method: "POST",
        body: JSON.stringify({ host: data.get("host"), token: data.get("token") }),
      });
      setSecrets(rows);
      setSaved("Token stored. Only the gateway can read it.");
      form.reset();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not store the token.");
    }
  }

  async function remove(host: string) {
    const rows = await api<Secret[]>(`/api/secrets/${encodeURIComponent(host)}`, { method: "DELETE" });
    setSecrets(rows);
  }

  async function toggle() {
    const next = await api<{ halt: boolean }>("/api/system/halt", {
      method: "POST",
      body: JSON.stringify({ halt: !halt }),
    });
    setHalt(next.halt);
  }

  return (
    <div className="flex w-full max-w-[720px] flex-col gap-6">
      <Card className="gap-4 rounded-[12px] border border-border px-4 py-4 ring-0" data-tour="token">
        <h2 className="text-base font-semibold">Customer API tokens</h2>
        <p className="text-sm text-muted-foreground">
          Paste the token for the API you are connecting. It is encrypted at rest. Models never see it.
        </p>
        <form className="flex flex-col gap-3" onSubmit={onSubmit}>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">API host</span>
            <Input name="host" required placeholder="api.calendly.com" aria-label="API host" />
          </label>
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">Personal access token</span>
            <Input name="token" type="password" required minLength={8} autoComplete="off" aria-label="Personal access token" />
          </label>
          <Button type="submit" data-testid="save-token">
            Save token
          </Button>
        </form>
        {saved ? <p className="text-sm text-foreground">{saved}</p> : null}
        {error ? <p className="text-sm text-error-text">{error}</p> : null}
      </Card>
      {secrets.length === 0 ? (
        <EmptyState title="No tokens saved" body="A run stops and asks here before it calls a customer API." />
      ) : (
        <ul className="flex flex-col gap-2">
          {secrets.map((secret) => (
            <li key={secret.host} className="flex items-center justify-between rounded-[12px] border border-border bg-card px-4 py-3">
              <span className="text-sm">
                {secret.host} · {secret.hint}
              </span>
              <Button type="button" variant="outline" onClick={() => void remove(secret.host)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h2 className="text-base font-semibold">Simulation mode</h2>
        <p className="text-sm text-muted-foreground">
          On, or whenever no model key is set, Nest can run a full simulated pipeline. Every simulated output is marked simulated. The screens match a real run.
        </p>
        <Button
          type="button"
          variant={simulation ? "default" : "outline"}
          data-testid="simulation-toggle"
          onClick={() => {
            const next = !simulation;
            void api<{ enabled: boolean }>("/api/account/simulation", {
              method: "POST",
              body: JSON.stringify({ enabled: next }),
            }).then((body) => setSimulation(body.enabled));
          }}
        >
          {simulation ? "Simulation on" : "Simulation off"}
        </Button>
      </Card>
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-tour="review">
        <h2 className="text-base font-semibold">Review policy</h2>
        <p className="text-sm text-muted-foreground">
          Automatic checks decide the next run. A person is pulled in when a gate fails, the spec is not read-only, spend crosses $1, or you require review.
        </p>
        <Button
          type="button"
          variant={review === "always" ? "default" : "outline"}
          data-testid="review-policy"
          onClick={() => {
            const next = review === "always" ? "auto" : "always";
            void api<{ review: "auto" | "always" }>("/api/system/review", {
              method: "POST",
              body: JSON.stringify({ review: next }),
            }).then((body) => setReview(body.review));
          }}
        >
          {review === "always" ? "Person reviews every run" : "Automatic checks"}
        </Button>
      </Card>
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h2 className="text-base font-semibold">Kill switch</h2>
        <p className="text-sm text-muted-foreground">Stops new tool calls and model calls for your account.</p>
        <Button type="button" variant={halt ? "destructive" : "outline"} data-testid="kill-switch" onClick={() => void toggle()}>
          {halt ? "Kill switch on" : "Kill switch off"}
        </Button>
      </Card>
    </div>
  );
}
