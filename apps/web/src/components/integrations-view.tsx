"use client";

import Link from "next/link";
import { useState } from "react";
import { BookOpen, KeyRound, SlidersHorizontal } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import { useSimulation } from "@/components/simulation-context";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIntegrationList, type IntegrationListItem } from "@/components/use-integrations";
import { api } from "@/lib/api";
import { formatSync } from "@/lib/format";
import { cn } from "cn";

type IntegrationRow = IntegrationListItem;

const filters = ["All", "Live", "Building", "Waiting approval", "Needs token", "Failing", "Halted"] as const;

export function IntegrationsView() {
  const { simulation, switching } = useSimulation();
  const [tick, setTick] = useState(0);
  const [restoring, setRestoring] = useState(false);
  const { rows, error } = useIntegrationList(tick);
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");

  async function restore() {
    setRestoring(true);
    try {
      await api("/api/sample/restore", { method: "POST", body: "{}" });
      setTick((value) => value + 1);
    } finally {
      setRestoring(false);
    }
  }

  const visible = (rows ?? []).filter((row) => filter === "All" || row.status === filter);

  return (
    <div className="flex w-full flex-col gap-6" data-tour="tour-integrations">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm leading-5 text-muted-foreground" data-testid="integration-count">
          {rows && !switching ? `${rows.length} ${rows.length === 1 ? "integration" : "integrations"}` : "Loading integrations"}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {simulation && !switching && rows && !rows.some((row) => row.sample) ? (
            <button
              type="button"
              className="text-sm font-semibold text-primary"
              data-testid="restore-sample"
              disabled={restoring}
              onClick={() => void restore()}
            >
              {restoring ? "Restoring Demo API" : "Restore Demo API"}
            </button>
          ) : null}
          <Link href="/new" className={cn(buttonVariants())}>
            New integration
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2" aria-label="Filter integrations">
        {filters.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={filter === item}
            onClick={() => setFilter(item)}
            className={cn(
              "h-8 rounded-lg px-3 text-sm leading-5 font-medium",
              filter === item ? "bg-tint text-primary" : "border border-border bg-card text-foreground",
            )}
          >
            {item === "All" ? (rows && !switching ? `All (${rows.length})` : "All") : item}
          </button>
        ))}
      </div>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {rows && !switching && rows.length === 0 ? (
        <>
          <Card className="gap-4 rounded-2xl border border-border bg-card px-5 py-5 ring-0">
            <p className="text-xs font-semibold tracking-wide text-primary uppercase">First-time admin</p>
            <h2 className="text-lg font-semibold">Three steps, then Nest runs the checks.</h2>
            <ol className="grid gap-3 md:grid-cols-3">
              <li className="flex gap-3 rounded-xl bg-tint/70 p-3">
                <BookOpen className="size-5 text-primary" aria-hidden="true" />
                <span className="text-sm">Paste an API docs URL. Nest reads the public page and drafts a read-only client.</span>
              </li>
              <li className="flex gap-3 rounded-xl bg-tint/70 p-3">
                <KeyRound className="size-5 text-primary" aria-hidden="true" />
                <span className="text-sm">If the API needs a key, enter it on the integration credential card. Settings holds the OpenRouter key and the spend and review settings.</span>
              </li>
              <li className="flex gap-3 rounded-xl bg-tint/70 p-3">
                <SlidersHorizontal className="size-5 text-primary" aria-hidden="true" />
                <span className="text-sm">Leave review on automatic, or require a person for every run.</span>
              </li>
            </ol>
          </Card>
          <EmptyState
            title="No integrations yet"
            body="Start one from an API docs URL."
          />
        </>
      ) : null}
      {rows && !switching && rows.length > 0 ? (
        <Card className="gap-0 overflow-hidden rounded-[12px] border border-border py-0 shadow-[0_1px_2px_#14142B14] ring-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-border bg-background hover:bg-background">
                  <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">Name</TableHead>
                  <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">Status</TableHead>
                  <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">Last sync</TableHead>
                  <TableHead className="h-10 px-4 text-xs font-semibold text-muted-foreground">Owner</TableHead>
                  <TableHead className="h-10 px-4 text-right">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((integration) => (
                  <TableRow key={integration.id} className="border-border hover:bg-tint">
                    <TableCell className="h-14 px-4 text-sm text-foreground">
                      <div className="font-medium">{integration.name || integration.app}</div>
                      {integration.name && integration.name !== integration.app ? (
                        <div className="text-xs text-muted-foreground">{integration.app}</div>
                      ) : null}
                    </TableCell>
                    <TableCell className="h-14 px-4">
                      <StatusBadge status={integration.status} />
                    </TableCell>
                    <TableCell className="h-14 px-4 text-sm text-foreground">
                      {formatSync(integration.lastSync)}
                    </TableCell>
                    <TableCell className="h-14 px-4 text-sm text-foreground">{integration.owner}</TableCell>
                    <TableCell className="h-14 px-4 pr-6 text-right">
                      <Link href={`/integrations/${integration.id}`} data-tour="tour-open" className="text-sm leading-5 font-semibold text-primary">
                        Open
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      ) : null}
      {rows && rows.length > 0 && visible.length === 0 ? (
        <EmptyState title="Nothing in this filter" body="Choose another status, or start a new integration." />
      ) : null}
    </div>
  );
}
