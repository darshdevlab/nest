"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

export function NewIntegrationForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [simulation, setSimulation] = useState(false);

  useEffect(() => {
    api<{ simulation: boolean }>("/api/session")
      .then((session) => setSimulation(session.simulation))
      .catch(() => setSimulation(false));
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const run = await api<{ id: string }>("/api/integrations", {
        method: "POST",
        body: JSON.stringify({ docsUrl: data.get("docsUrl") }),
      });
      router.push(`/runs/${run.id}`);
    } catch (reason) {
      setPending(false);
      setError(reason instanceof Error ? reason.message : "Could not start the run.");
    }
  }

  async function demo(scenario: "demo-happy" | "demo-gate") {
    setPending(true);
    setError(null);
    try {
      const run = await api<{ id: string }>("/api/integrations", {
        method: "POST",
        body: JSON.stringify({ docsUrl: "https://developer.calendly.com/api-docs", scenario }),
      });
      router.push(`/runs/${run.id}`);
    } catch (reason) {
      setPending(false);
      setError(reason instanceof Error ? reason.message : "Could not start the simulation.");
    }
  }

  return (
    <Card className="w-full max-w-[640px] gap-6 rounded-[12px] border border-border px-6 py-8 shadow-[0_1px_2px_#14142B14] ring-0">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl leading-7 font-semibold text-foreground">New integration</h2>
        <p className="text-sm leading-5 text-muted-foreground">
          Paste the https URL of the API docs. Nest fetches and reads that page. Spec approval and production promotion both wait for you.
        </p>
      </div>
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">API docs URL</span>
          <Input name="docsUrl" type="url" required placeholder="https://developer.calendly.com/api-docs" aria-label="API docs URL" data-tour="docs-url" />
        </label>
        {error ? (
          <p className="text-sm text-error-text" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending} data-testid="start-run">
          {pending ? "Reading docs" : "Start run"}
        </Button>
        {simulation ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={pending} data-testid="demo-happy" onClick={() => void demo("demo-happy")}>
              Happy path demo
            </Button>
            <Button type="button" variant="outline" disabled={pending} data-testid="demo-gate" onClick={() => void demo("demo-gate")}>
              Gate failure demo
            </Button>
          </div>
        ) : null}
      </form>
    </Card>
  );
}
