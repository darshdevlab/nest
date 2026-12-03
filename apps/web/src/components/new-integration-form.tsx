"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSimulation } from "@/components/simulation-context";
import { api } from "@/lib/api";

type SourceMode = "url" | "text" | "file";

export function NewIntegrationForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [mode, setMode] = useState<SourceMode>("url");
  const [approval, setApproval] = useState<"auto" | "ask">("ask");
  const [docsText, setDocsText] = useState("");
  const [filename, setFilename] = useState("");
  const { simulation } = useSimulation();

  useEffect(() => {
    api<{ review: string }>("/api/system/halt")
      .then((body) => setApproval(body.review === "always" ? "ask" : "auto"))
      .catch(() => setApproval("ask"));
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const docsUrl = String(data.get("docsUrl") ?? "").trim();
    if (!name) {
      setError("Integration name is required.");
      return;
    }
    if (mode !== "url" && docsText.trim().length < 12) {
      setError(mode === "file" ? "Choose a documentation file." : "Paste the documentation.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const payload: Record<string, string> = { approval, flow: "product", name };
      if (mode === "url") payload.docsUrl = docsUrl;
      if (mode === "text" || mode === "file") {
        payload.docsText = docsText;
        if (mode === "file") payload.filename = filename;
      }
      const run = await api<{ id: string; integrationId: string }>("/api/integrations", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      router.push(`/integrations/${run.integrationId}`);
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

  async function readFile(file: File) {
    const text = await file.text();
    setFilename(file.name);
    setDocsText(text);
  }

  return (
    <Card className="w-full gap-6 rounded-[12px] border border-border px-4 py-8 shadow-[0_1px_2px_#14142B14] ring-0 sm:px-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl leading-7 font-semibold text-foreground">New integration</h2>
        <p className="text-sm leading-5 text-muted-foreground">
          Start from a docs URL, pasted text, or a file. Choose whether Nest should auto approve or ask you first.
        </p>
      </div>
      <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">Integration name</span>
          <Input
            name="name"
            required
            maxLength={80}
            placeholder="Calendly - Sales team"
            aria-label="Integration name"
            data-testid="integration-name"
          />
          <span className="text-xs text-muted-foreground">
            Required. The same service can be added more than once when each name is different.
          </span>
        </label>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Documentation source">
          {(
            [
              ["url", "Docs URL"],
              ["text", "Pasted text"],
              ["file", "Upload file"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              data-testid={`source-${value}`}
              onClick={() => setMode(value)}
              className={`h-8 rounded-lg px-3 text-sm font-semibold ${mode === value ? "bg-tint text-primary" : "border border-border text-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {mode === "url" ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-foreground">API docs URL</span>
            <Input name="docsUrl" type="url" required placeholder="https://api.example.com/docs" aria-label="API docs URL" data-tour="docs-url" />
          </label>
        ) : null}
        {mode === "text" ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-foreground">Documentation</span>
            <textarea
              value={docsText}
              onChange={(event) => setDocsText(event.target.value)}
              required
              data-testid="docs-text"
              aria-label="Pasted documentation"
              className="min-h-32 rounded-lg border border-border bg-card px-3 py-2 text-sm"
            />
          </label>
        ) : null}
        {mode === "file" ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-foreground">File</span>
            <input
              type="file"
              accept=".md,.txt,.json,.yaml,.yml"
              data-testid="docs-file"
              aria-label="Documentation file"
              className="text-sm"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void readFile(file);
              }}
            />
            {filename ? <span className="truncate text-xs text-muted-foreground">{filename}</span> : null}
          </label>
        ) : null}
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-foreground">Approval</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="approval" checked={approval === "auto"} onChange={() => setApproval("auto")} data-testid="approval-auto" />
            Auto approve
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="approval" checked={approval === "ask"} onChange={() => setApproval("ask")} data-testid="approval-ask" />
            Ask before approve
          </label>
        </fieldset>
        {error ? (
          <p className="text-sm break-words text-error-text" role="alert" data-testid="form-error">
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
