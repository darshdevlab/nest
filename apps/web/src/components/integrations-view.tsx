"use client";

import Link from "next/link";
import { useState } from "react";
import { BookOpen, KeyRound, MoreHorizontal, SlidersHorizontal } from "lucide-react";
import { RichEmpty } from "@/components/rich-empty";
import { StatusBadge } from "@/components/status-badge";
import { useSimulation } from "@/components/simulation-context";
import { IntegrateNewButton } from "@/components/integrate-new-button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIntegrationList, type IntegrationListItem } from "@/components/use-integrations";
import { api } from "@/lib/api";
import { formatSync } from "@/lib/format";
import { cn } from "cn";

type IntegrationRow = IntegrationListItem;

const filters = ["All", "Live", "Building", "Waiting approval", "Needs token", "Waiting for GitHub", "Failing", "Halted"] as const;

export function IntegrationsView() {
  const { simulation, switching, ready } = useSimulation();
  const [tick, setTick] = useState(0);
  const [restoring, setRestoring] = useState(false);
  const { rows, error } = useIntegrationList(tick);
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [remove, setRemove] = useState<IntegrationRow | null>(null);
  const [typedName, setTypedName] = useState("");
  const [removeError, setRemoveError] = useState<string | null>(null);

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
          {ready && simulation && !switching && rows && !rows.some((row) => row.sample) ? (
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
          <IntegrateNewButton />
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
              item === "All" && "min-w-[4.75rem] tabular-nums",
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
            <ol className="grid grid-cols-1 gap-3 md:grid-cols-3">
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
          <RichEmpty
            title="No integrations yet"
            body="Start one from an API docs URL. The list below is a preview of the rows you will get."
            preview={["Name and status", "Last sync", "Owner"]}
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
                  <TableHead className="hidden h-10 px-4 text-xs font-semibold text-muted-foreground sm:table-cell">Last sync</TableHead>
                  <TableHead className="hidden h-10 px-4 text-xs font-semibold text-muted-foreground md:table-cell">Owner</TableHead>
                  <TableHead className="h-10 px-4 text-right">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((integration) => (
                  <TableRow key={integration.id} className="border-border hover:bg-tint">
                    <TableCell className="h-14 px-3 text-sm whitespace-normal text-foreground sm:px-4">
                      <div className="font-medium">{integration.name || integration.app}</div>
                      {integration.name && integration.name !== integration.app ? (
                        <div className="text-xs text-muted-foreground">{integration.app}</div>
                      ) : null}
                      <div className="text-xs text-muted-foreground sm:hidden">Last sync {formatSync(integration.lastSync)}</div>
                    </TableCell>
                    <TableCell className="h-14 px-2 sm:px-4">
                      <StatusBadge status={integration.status} />
                    </TableCell>
                    <TableCell className="hidden h-14 px-4 text-sm text-foreground sm:table-cell">
                      {formatSync(integration.lastSync)}
                    </TableCell>
                    <TableCell className="hidden h-14 px-4 text-sm text-foreground md:table-cell">{integration.owner}</TableCell>
                    <TableCell className="h-14 px-2 pr-3 text-right sm:px-4 sm:pr-6">
                      <div className="relative inline-flex items-center gap-3">
                        <Link href={`/integrations/${integration.id}`} data-tour="tour-open" className="text-sm leading-5 font-semibold text-primary">
                          Open
                        </Link>
                        <button type="button" aria-label={`Actions for ${integration.name || integration.app}`} aria-expanded={menuId === integration.id} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" onClick={() => setMenuId(menuId === integration.id ? null : integration.id)}>
                          <MoreHorizontal className="size-4" aria-hidden="true" />
                        </button>
                        {menuId === integration.id ? (
                          <div className="absolute top-1/2 right-full z-20 mr-2 w-44 -translate-y-1/2 rounded-xl border border-border bg-card p-1 text-left shadow-lg">
                            <button
                              type="button"
                              className="w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-error-text"
                              onClick={() => {
                                setMenuId(null);
                                setTypedName("");
                                setRemoveError(null);
                                setRemove(integration);
                              }}
                            >
                              Delete integration
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      ) : null}
      {remove ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142033]/50 p-4">
          <div role="dialog" aria-modal="true" data-testid="delete-dialog" className="w-full max-w-md rounded-2xl bg-card p-5">
            <h2 className="text-lg font-semibold">Delete {remove.name || remove.app}</h2>
            <p className="mt-2 text-sm text-muted-foreground">Type the exact name to confirm.</p>
            <input className="mt-3 h-11 w-full rounded-lg border border-border px-3 text-sm" data-testid="delete-confirm-name" value={typedName} onChange={(event) => setTypedName(event.target.value)} />
            {removeError ? <p className="mt-2 text-sm text-error-text">{removeError}</p> : null}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="h-9 rounded-lg px-3 text-sm font-semibold" onClick={() => setRemove(null)}>Cancel</button>
              <button
                type="button"
                data-testid="delete-confirm"
                className="h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
                onClick={() => {
                  const name = remove.name || remove.app;
                  if (typedName.trim() !== name) {
                    setRemoveError("Type the exact name.");
                    return;
                  }
                  void api(`/api/integrations/${remove.id}`, { method: "DELETE", body: JSON.stringify({ name }) }).then(() => {
                    setRemove(null);
                    setTick((value) => value + 1);
                  }).catch((reason: Error) => setRemoveError(reason.message));
                }}
              >
                Delete integration
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {rows && rows.length > 0 && visible.length === 0 ? (
        <RichEmpty title="Nothing in this filter" body="Choose another status, or start a new integration." preview={["Live", "Building", "Waiting for GitHub"]} />
      ) : null}
    </div>
  );
}
