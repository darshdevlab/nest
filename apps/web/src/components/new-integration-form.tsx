"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

export function NewIntegrationForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const body = await api<{ run: { id: string } }>("/api/integrations", {
        method: "POST",
        body: JSON.stringify({
          docsUrl: data.get("docsUrl"),
          scenario: data.get("scenario"),
          mode: data.get("mode"),
          app: "Calendly",
        }),
      });
      router.push(`/runs/${body.run.id}`);
    } catch (reason) {
      setPending(false);
      setError(reason instanceof Error ? reason.message : "Could not start the run.");
    }
  }

  return (
    <Card className="w-full max-w-[640px] gap-6 rounded-[12px] border border-border px-6 py-8 shadow-[0_1px_2px_#14142B14] ring-0">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl leading-7 font-semibold text-foreground">New integration</h2>
        <p className="text-sm leading-5 text-muted-foreground">
          Paste the API docs URL. The preview runs the Calendly demo with scripted agents and fixture data.
        </p>
      </div>
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">API docs URL</span>
          <Input
            name="docsUrl"
            type="url"
            required
            defaultValue="https://developer.calendly.com/api-docs"
            aria-label="API docs URL"
          />
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">Scenario</span>
          <select
            name="scenario"
            aria-label="Scenario"
            className="h-10 rounded-lg border border-border bg-white px-3 text-sm"
            defaultValue="happy"
          >
            <option value="happy">Happy path</option>
            <option value="fix-loop">Tests fail, then Developer fixes</option>
            <option value="qa-reject">QA rejects</option>
            <option value="human-reject">Stop for a human no</option>
          </select>
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">Approval</span>
          <select
            name="mode"
            aria-label="Approval mode"
            className="h-10 rounded-lg border border-border bg-white px-3 text-sm"
            defaultValue="auto"
          >
            <option value="auto">Auto through spec, stop before production</option>
            <option value="manual">Stop at spec approval</option>
          </select>
        </label>
        {error ? (
          <p className="text-sm text-error-text" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending} data-testid="start-run">
          {pending ? "Starting" : "Start run"}
        </Button>
      </form>
    </Card>
  );
}
